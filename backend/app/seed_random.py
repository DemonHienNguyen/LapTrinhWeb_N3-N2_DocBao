"""Sinh ~120 bài báo ngẫu nhiên vào database để có dữ liệu demo phong phú.

Chạy trong thư mục backend/ (sau khi đã chạy `python -m app.seed` ít nhất một lần):

    python -m app.seed_random

- Dùng random.seed cố định nên nội dung "ngẫu nhiên nhưng lặp lại được": chạy lại vẫn
  ra đúng bộ bài đó.
- Mỗi bài có slug cố định (bai-ngau-nhien-001-...) nên chạy lại chỉ cập nhật, không nhân đôi.
- Phần lớn bài ở trạng thái published để hiện trên trang chủ; có một ít pending/draft/rejected
  để thử luồng duyệt ở trang quản trị.
"""

import random
import sys
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app import models  # noqa: F401 - đăng ký toàn bộ model trước khi truy vấn
from app.db.session import Base, SessionLocal, engine
from app.models import Article, ArticleTag, Category, Tag, User

TOTAL = 120
RANDOM_SEED = 29112026
NOW = datetime(2026, 11, 29, 18, 0)
PUBLISHED = 112
PENDING = 5
DRAFT = 2
# 112 + 5 + 2 + 1 (rejected) = 120

THUMBNAILS = (
    "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1495020689067-958852a7765e?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&w=1000&q=80",
    "https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?auto=format&fit=crop&w=1000&q=80",
)

CATEGORY_CONTENT = {
    "thoi-su": {
        "subjects": ("Hà Nội", "TP.HCM", "Đà Nẵng", "Cần Thơ", "Hải Phòng", "Quảng Ninh", "Nghệ An", "Huế"),
        "actions": ("ráo riết triển khai", "đẩy nhanh tiến độ", "siết chặt kiểm tra", "công bố kế hoạch",
                    "điều chỉnh phương án", "tăng cường giám sát"),
        "objects": ("các dự án hạ tầng trọng điểm", "công tác phòng chống thiên tai", "đề án cải tạo đô thị",
                    "kế hoạch phân luồng giao thông", "chương trình an sinh xã hội", "công tác quản lý trật tự xây dựng"),
        "times": ("trước mùa mưa bão", "trong quý cuối năm", "trước dịp Tết", "giai đoạn 2026-2027",
                  "những tháng cuối năm", "trước thềm năm mới"),
        "summaries": (
            "Chính quyền {subject} cho biết sẽ {action} {obj} nhằm bảo đảm tiến độ và an toàn cho người dân.",
            "Nhiều đơn vị tại {subject} đang phối hợp để {action} {obj}, ưu tiên những khu vực đông dân cư.",
            "Kế hoạch {action} {obj} của {subject} được điều chỉnh để phù hợp với tình hình thực tế.",
        ),
        "openers": (
            "Tại {subject}, các đơn vị chức năng đang {action} {obj} theo chỉ đạo từ đầu năm.",
            "Sau nhiều cuộc họp rà soát, {subject} quyết định {action} {obj} với lộ trình cụ thể từng tháng.",
            "{subject} vừa công bố kế hoạch {action} {obj}, trong đó nêu rõ trách nhiệm của từng đơn vị.",
        ),
        "heads": ("Ưu tiên an toàn cho người dân", "Lộ trình và nguồn lực thực hiện", "Những điểm cần giám sát",
                  "Kinh nghiệm từ các địa phương"),
        "details": (
            "Theo báo cáo, phần lớn hạng mục đã hoàn thành khảo sát và đang bước vào giai đoạn thi công hoặc triển khai thí điểm. Các đơn vị được yêu cầu cập nhật tiến độ hằng tuần.",
            "Đại diện đơn vị quản lý cho biết việc {action} {obj} được chia thành nhiều giai đoạn để không ảnh hưởng sinh hoạt của người dân.",
            "Nguồn lực được bố trí theo thứ tự ưu tiên, tập trung trước cho khu vực có nguy cơ cao và nơi đang thiếu hạ tầng thiết yếu.",
        ),
        "impacts": (
            "Nhiều hộ dân bày tỏ mong muốn tiến độ được công khai để họ chủ động sắp xếp công việc. Các chuyên gia cũng đề nghị minh bạch thông tin trong suốt quá trình thực hiện.",
            "Khi {obj} được xử lý, áp lực lên hạ tầng khu vực lân cận dự kiến giảm đáng kể, đặc biệt trong giờ cao điểm.",
            "Việc {action} {obj} được kỳ vọng tạo điều kiện thuận lợi hơn cho doanh nghiệp nhỏ và người dân sinh sống lâu năm tại địa bàn.",
        ),
        "quotes": (
            "“Chúng tôi đặt mục tiêu hoàn thành đúng kế hoạch, không để phát sinh kéo dài” – đại diện đơn vị quản lý nói.",
            "“Người dân cần được biết rõ lịch trình để chủ động” – một cán bộ địa phương chia sẻ.",
            "“Ưu tiên hàng đầu vẫn là an toàn, sau đó mới đến tiến độ” – lãnh đạo địa phương khẳng định.",
        ),
        "bullets": (
            "Công khai tiến độ theo tuần trên cổng thông tin của địa phương.",
            "Bố trí đường tránh tạm thời cho khu vực thi công.",
            "Tiếp nhận phản ánh qua đường dây nóng và xử lý trong 48 giờ.",
            "Rà soát lại phương án an toàn trước mỗi giai đoạn mới.",
        ),
        "closings": (
            "Các đơn vị liên quan sẽ tiếp tục họp giao ban định kỳ để kịp thời tháo gỡ vướng mắc và báo cáo kết quả.",
            "Người dân được khuyến nghị theo dõi thông báo chính thức để cập nhật thay đổi về lịch trình.",
            "Kết quả thực hiện sẽ được tổng hợp, đánh giá và công bố trước khi chuyển sang giai đoạn tiếp theo.",
        ),
    },
    "cong-nghe": {
        "subjects": ("trí tuệ nhân tạo", "điện toán đám mây", "thiết bị di động", "nền tảng dữ liệu lớn",
                     "an ninh mạng", "nông nghiệp số", "giáo dục số", "thương mại điện tử"),
        "actions": ("thay đổi", "mở ra hướng mới cho", "đặt ra yêu cầu mới với", "giúp tối ưu",
                    "tạo áp lực cạnh tranh cho", "hỗ trợ đáng kể cho"),
        "objects": ("cách doanh nghiệp vận hành", "trải nghiệm người dùng", "quy trình sản xuất",
                    "công tác đào tạo nội bộ", "hệ thống bán hàng", "cách các nhóm làm việc từ xa"),
        "times": ("trong năm 2026", "ở giai đoạn hiện nay", "khi chi phí hạ tầng giảm", "giữa làn sóng chuyển đổi số",
                  "trong bối cảnh cạnh tranh mới"),
        "summaries": (
            "{subject} {action} {obj}, đồng thời đặt ra yêu cầu mới về kỹ năng và quản trị dữ liệu.",
            "Nhiều nhóm kỹ thuật đang tận dụng {subject} để {action} {obj} một cách hiệu quả hơn.",
            "Chuyên gia cho rằng {subject} sẽ tiếp tục {action} {obj} {time}.",
        ),
        "openers": (
            "{subject} không còn là khái niệm xa vời mà đã đi vào công việc hằng ngày của nhiều nhóm.",
            "Các doanh nghiệp Việt Nam đang thử nghiệm {subject} để {action} {obj}.",
            "Sự phát triển nhanh của {subject} khiến nhiều tổ chức phải xem lại cách {action} {obj}.",
        ),
        "heads": ("Bắt đầu từ bài toán cụ thể", "Dữ liệu và quy trình đi kèm", "Kỹ năng con người vẫn quyết định",
                  "Thử nghiệm nhỏ, đo lường rõ"),
        "details": (
            "Thay vì đầu tư dàn trải, nhiều nhóm chọn một bài toán hẹp, đo lường kết quả trong vài tuần rồi mới mở rộng. Cách làm này giúp hạn chế rủi ro và chi phí.",
            "Chất lượng dữ liệu đầu vào quyết định phần lớn kết quả. Các đơn vị dành thời gian chuẩn hóa dữ liệu trước khi đưa vào hệ thống mới.",
            "Công cụ chỉ phát huy hiệu quả khi người dùng được hướng dẫn và có quy trình kiểm tra chéo. Nhiều nhóm đặt ra quy tắc rõ ràng về việc kiểm chứng kết quả tự động.",
        ),
        "impacts": (
            "Nhờ {subject}, thời gian xử lý một số công việc lặp lại giảm đáng kể, nhân sự có thêm thời gian cho việc cần tư duy.",
            "Tuy vậy, việc phụ thuộc quá nhiều vào công cụ có thể tạo ra lỗ hổng nếu thiếu kiểm soát. Các chuyên gia khuyến nghị duy trì bước rà soát thủ công.",
            "Người dùng cuối ghi nhận trải nghiệm nhanh hơn, nhưng cũng yêu cầu cao hơn về tính minh bạch và quyền riêng tư.",
        ),
        "quotes": (
            "“Công nghệ chỉ là công cụ, quyết định vẫn nằm ở con người” – một kỹ sư trưởng nhận định.",
            "“Hãy bắt đầu từ một quy trình nhỏ và đo lường thật kỹ” – chuyên gia tư vấn khuyên.",
            "“Kiểm chứng thông tin là kỹ năng bắt buộc trong môi trường số” – đại diện nhóm đào tạo cho biết.",
        ),
        "bullets": (
            "Chọn một quy trình cụ thể để thử nghiệm trước.",
            "Chuẩn hóa dữ liệu và phân quyền truy cập rõ ràng.",
            "Đo lường thời gian tiết kiệm và tỷ lệ lỗi.",
            "Đào tạo ngắn cho người dùng trước khi mở rộng.",
        ),
        "closings": (
            "Các nhóm triển khai cho biết sẽ tiếp tục đánh giá định kỳ để điều chỉnh cách sử dụng cho phù hợp.",
            "Bài học chung là cần kiên nhẫn, đo lường và lắng nghe phản hồi từ người dùng thực tế.",
            "Trong thời gian tới, nhiều tổ chức dự kiến mở rộng thử nghiệm sang các bộ phận khác.",
        ),
    },
    "kinh-doanh": {
        "subjects": ("doanh nghiệp bán lẻ", "hộ kinh doanh", "chuỗi cửa hàng", "công ty thương mại",
                     "doanh nghiệp sản xuất", "đơn vị vận chuyển", "thương hiệu nội địa", "cửa hàng trực tuyến"),
        "actions": ("đẩy mạnh", "tái cơ cấu", "tối ưu", "mở rộng", "thử nghiệm", "siết lại"),
        "objects": ("kênh bán hàng", "hoạt động bán hàng đa kênh", "trải nghiệm khách hàng", "chuỗi cung ứng",
                    "danh mục sản phẩm", "chương trình khách hàng thân thiết"),
        "times": ("dịp cuối năm", "trong quý tới", "khi sức mua phục hồi", "giữa mùa cao điểm",
                  "trong bối cảnh cạnh tranh gay gắt"),
        "summaries": (
            "{subject} đang {action} {obj} để giữ nhịp tăng trưởng {time}.",
            "Nhiều {subject} lựa chọn {action} {obj} thay vì mở rộng tràn lan.",
            "{subject} ghi nhận thay đổi rõ rệt sau khi {action} {obj}.",
        ),
        "openers": (
            "{time}, các {subject} phải cân nhắc kỹ giữa tăng doanh thu và kiểm soát chi phí.",
            "Khảo sát nhanh cho thấy phần lớn {subject} đang {action} {obj}.",
            "Bài toán của {subject} hiện nay là làm sao {action} {obj} mà vẫn giữ chất lượng.",
        ),
        "heads": ("Chọn kênh chủ lực", "Dữ liệu khách hàng là tài sản", "Quản trị tồn kho chặt hơn",
                  "Đo lường hiệu quả từng tháng"),
        "details": (
            "Các đơn vị thành công thường tập trung vào vài kênh chính thay vì có mặt ở mọi nơi. Họ theo dõi chi phí trên từng đơn hàng để biết kênh nào thực sự hiệu quả.",
            "Việc đồng bộ tồn kho giữa cửa hàng và kênh trực tuyến giúp hạn chế tình trạng nhận đơn rồi báo hết hàng, qua đó giữ uy tín với khách.",
            "Thông tin liên hệ, lịch sử mua và phản hồi của khách được lưu trữ cẩn thận, tuân thủ quy định bảo vệ dữ liệu cá nhân.",
        ),
        "impacts": (
            "Nhờ {action} {obj}, nhiều đơn vị giảm được chi phí dư thừa và tăng tỷ lệ khách quay lại.",
            "Khách hàng phản hồi tốt hơn khi thời gian giao hàng ổn định và chính sách đổi trả rõ ràng.",
            "Đội ngũ bán hàng có thêm dữ liệu để tư vấn đúng nhu cầu thay vì chạy theo doanh số ngắn hạn.",
        ),
        "quotes": (
            "“Không cần có mặt ở mọi nền tảng, chỉ cần làm tốt vài kênh chính” – một chủ chuỗi cửa hàng chia sẻ.",
            "“Chi phí ẩn thường nằm ở khâu vận hành, không phải giá bán” – chuyên gia bán lẻ nhận định.",
            "“Khách quay lại mới là chỉ số đáng tin” – đại diện doanh nghiệp cho biết.",
        ),
        "bullets": (
            "Đồng bộ tồn kho giữa cửa hàng và kênh trực tuyến.",
            "Trả lời tin nhắn khách trong vòng vài giờ.",
            "Tính chi phí quảng cáo trên từng đơn hàng.",
            "Rà soát danh mục sản phẩm mỗi quý.",
        ),
        "closings": (
            "Các doanh nghiệp cho biết sẽ tiếp tục theo dõi sát chỉ số bán hàng để điều chỉnh kế hoạch trong các tháng tiếp theo.",
            "Việc giữ nhịp tăng trưởng bền vững được đánh giá quan trọng hơn việc bùng nổ trong một vài tuần.",
            "Kinh nghiệm chung là cần kiên trì với kênh đã chọn thay vì thay đổi liên tục.",
        ),
    },
    "doi-song": {
        "subjects": ("nhiều gia đình trẻ", "cư dân đô thị", "học sinh cuối cấp", "người làm việc văn phòng",
                     "các bậc phụ huynh", "nhóm người cao tuổi", "sinh viên", "người lao động tự do"),
        "actions": ("điều chỉnh", "duy trì", "thay đổi", "tìm cách cân bằng", "đặt lại ưu tiên cho", "chia sẻ"),
        "objects": ("nhịp sinh hoạt", "thói quen đọc tin", "cách sắp xếp không gian sống", "thời gian dành cho gia đình",
                    "kế hoạch chi tiêu", "cách chăm sóc sức khỏe tinh thần"),
        "times": ("khi thành phố trở lại nhịp bình thường", "trong những tháng cuối năm", "sau một năm nhiều biến động",
                  "khi công việc dần ổn định", "trong giai đoạn chuyển mùa"),
        "summaries": (
            "{subject} đang {action} {obj} để cuộc sống dễ chịu hơn {time}.",
            "Những thay đổi nhỏ trong {obj} giúp {subject} giảm bớt căng thẳng.",
            "Chuyên gia gợi ý {subject} nên {action} {obj} một cách thực tế.",
        ),
        "openers": (
            "{time}, {subject} bắt đầu nhìn lại cách sắp xếp công việc và sinh hoạt hằng ngày.",
            "Không ít {subject} chọn {action} {obj} thay vì cố gắng làm mọi thứ cùng lúc.",
            "Câu chuyện của {subject} cho thấy {obj} ảnh hưởng trực tiếp đến chất lượng sống.",
        ),
        "heads": ("Bắt đầu từ việc nhỏ", "Nghỉ ngắn đều đặn", "Không gian sống ảnh hưởng tâm trạng",
                  "Tìm hỗ trợ khi cần"),
        "details": (
            "Các chuyên gia khuyên chia mục tiêu lớn thành việc nhỏ để dễ duy trì. Một thay đổi vài phút mỗi ngày thường bền hơn một kế hoạch dày đặc.",
            "Những khoảng nghỉ ngắn sau mỗi giờ làm việc giúp giảm mỏi mắt và cải thiện khả năng tập trung. Đi bộ nhanh cũng là cách vận động dễ duy trì.",
            "Việc dọn dẹp, sắp xếp lại góc làm việc tạo cảm giác kiểm soát tốt hơn, nhất là khi công việc nhiều việc phát sinh.",
        ),
        "impacts": (
            "Nhiều người cho biết {obj} được sắp xếp hợp lý giúp họ ngủ tốt hơn và ít cáu gắt hơn.",
            "Khi {subject} {action} {obj}, các cuộc trò chuyện trong gia đình trở nên nhẹ nhàng hơn.",
            "Dù vậy, mỗi người cần lắng nghe cơ thể và điều kiện thực tế để chọn cách phù hợp, tránh áp lực phải hoàn hảo.",
        ),
        "quotes": (
            "“Điều quan trọng là duy trì được, không phải làm thật nhiều trong một ngày” – một chuyên gia tâm lý chia sẻ.",
            "“Tôi học cách nói không với những việc không thật sự cần thiết” – một người làm văn phòng kể.",
            "“Chia sẻ sớm giúp mọi chuyện nhẹ hơn” – một phụ huynh nhận xét.",
        ),
        "bullets": (
            "Dành 10 phút đi bộ mỗi ngày.",
            "Đặt giờ cố định để tắt thông báo công việc.",
            "Sắp xếp lại bàn làm việc mỗi cuối tuần.",
            "Nói chuyện với người thân hoặc chuyên gia khi căng thẳng kéo dài.",
        ),
        "closings": (
            "Các chuyên gia nhấn mạnh không có công thức chung, điều quan trọng là điều chỉnh dần cho phù hợp với từng người.",
            "Nhiều người cho biết chỉ cần vài thay đổi nhỏ đã thấy cuộc sống dễ chịu hơn rõ rệt.",
            "Việc duy trì đều đặn trong vài tháng được xem là yếu tố quyết định hiệu quả.",
        ),
    },
    "the-gioi": {
        "subjects": ("nhiều thành phố lớn", "các quốc gia châu Âu", "khu vực Đông Nam Á", "những nền kinh tế mới nổi",
                     "các đô thị ven biển", "nhiều trường đại học", "các hãng công nghệ toàn cầu", "thị trường lao động quốc tế"),
        "actions": ("thúc đẩy", "xem lại", "tăng cường", "thử nghiệm", "mở rộng",
                    "điều chỉnh chiến lược"),
        "objects": ("giao thông công cộng", "chính sách năng lượng", "chương trình đào tạo", "hợp tác khu vực",
                    "mô hình làm việc linh hoạt", "quy định về dữ liệu"),
        "times": ("trong thập kỷ này", "giai đoạn 2026-2030", "khi dân số già hóa", "trước áp lực biến đổi khí hậu",
                  "trong bối cảnh toàn cầu hóa chậm lại"),
        "summaries": (
            "{subject} đang {action} {obj} {time}, tạo ra cả cơ hội và thách thức.",
            "Kinh nghiệm từ {subject} cho thấy {obj} cần được {action} một cách thận trọng.",
            "Nhiều nơi trên thế giới đang {action} {obj} để thích ứng với điều kiện mới.",
        ),
        "openers": (
            "{subject} được xem là những nơi thử nghiệm nhiều mô hình mới về {obj}.",
            "{time}, {subject} buộc phải {action} {obj} để duy trì sức cạnh tranh.",
            "Các báo cáo quốc tế ghi nhận {subject} đang {action} {obj} mạnh mẽ hơn trước.",
        ),
        "heads": ("Ưu tiên trải nghiệm hằng ngày", "Hợp tác thay vì làm riêng lẻ", "Dữ liệu cần được chia sẻ có kiểm soát",
                  "Bài học cho các nước đang phát triển"),
        "details": (
            "Khoảng cách tới trạm, tần suất và khả năng chuyển tuyến là những yếu tố quyết định việc người dân có bỏ xe cá nhân hay không.",
            "Các chương trình thành công thường có sự tham gia của nhiều bên: chính quyền, doanh nghiệp và cộng đồng cư dân.",
            "Việc đánh giá tác động được thực hiện định kỳ, dựa trên dữ liệu thu thập tại chỗ thay vì chỉ dựa vào dự báo.",
        ),
        "impacts": (
            "Kết quả ban đầu cho thấy chất lượng không khí và thời gian di chuyển được cải thiện ở những khu vực thí điểm.",
            "Tuy vậy, chi phí đầu tư và việc duy trì vận hành vẫn là bài toán lớn với nhiều địa phương.",
            "Người dân được khuyến khích tham gia góp ý trong suốt quá trình triển khai để điều chỉnh kịp thời.",
        ),
        "quotes": (
            "“Không có giải pháp nào dùng chung cho mọi thành phố” – một chuyên gia quy hoạch nhận định.",
            "“Điều cốt lõi là đặt người dùng ở trung tâm” – đại diện một dự án quốc tế chia sẻ.",
            "“Dữ liệu mở giúp niềm tin công chúng tốt hơn” – một nhà nghiên cứu cho biết.",
        ),
        "bullets": (
            "Đo lường tác động trước khi mở rộng mô hình.",
            "Lắng nghe phản hồi của người dân tại khu vực thí điểm.",
            "Công khai dữ liệu ở mức phù hợp.",
            "Duy trì nguồn lực cho giai đoạn vận hành.",
        ),
        "closings": (
            "Các tổ chức quốc tế cho biết sẽ tiếp tục theo dõi và tổng kết kinh nghiệm để chia sẻ cho các địa phương khác.",
            "Giới chuyên gia nhận định quá trình chuyển đổi sẽ còn kéo dài, đòi hỏi sự kiên trì và hợp tác.",
            "Những kết quả sơ bộ đang được xem là tín hiệu tích cực, dù còn nhiều việc phải làm.",
        ),
    },
}


def build_content(rng: random.Random, data: dict, subject: str, obj: str, action: str, time: str) -> str:
    def fill(template: str) -> str:
        return template.format(subject=subject, obj=obj, action=action, time=time)

    parts = [
        f"<p>{fill(rng.choice(data['openers']))}</p>",
        f"<h2>{rng.choice(data['heads'])}</h2>",
        f"<p>{fill(rng.choice(data['details']))}</p>",
        f"<p>{fill(rng.choice(data['impacts']))}</p>",
    ]
    if rng.random() < 0.55:
        bullets = rng.sample(data["bullets"], k=rng.randint(2, 3))
        parts.append("<ul>" + "".join(f"<li>{fill(item)}</li>" for item in bullets) + "</ul>")
    parts.append(f"<blockquote>{fill(rng.choice(data['quotes']))}</blockquote>")
    parts.append(f"<p>{fill(rng.choice(data['closings']))}</p>")
    return "\n".join(parts)


def build_article(rng: random.Random, category_slug: str, index: int) -> dict:
    data = CATEGORY_CONTENT[category_slug]
    subject = rng.choice(data["subjects"])
    action = rng.choice(data["actions"])
    obj = rng.choice(data["objects"])
    time = rng.choice(data["times"])

    title = f"{subject} {action} {obj} {time}"
    title = title[0].upper() + title[1:]
    summary = rng.choice(data["summaries"]).format(
        subject=subject, obj=obj, action=action, time=time
    )
    content = build_content(rng, data, subject, obj, action, time)

    created_at = NOW - timedelta(
        days=rng.randint(0, 74),
        hours=rng.randint(0, 12),
        minutes=rng.randint(0, 59),
    )
    return {
        # Slug cố định theo số thứ tự: đổi nội dung vẫn cập nhật đúng bài, không sinh bài trùng
        "slug": f"bai-ngau-nhien-{index:03d}",
        "title": title[:255],
        "summary": summary,
        "content": content,
        "category": category_slug,
        "thumbnail": rng.choice(THUMBNAILS),
        "created_at": created_at,
        "views": rng.randint(90, 9800),
    }


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    rng = random.Random(RANDOM_SEED)
    statuses = (
        ["published"] * PUBLISHED
        + ["pending"] * PENDING
        + ["draft"] * DRAFT
        + ["rejected"]
    )
    rng.shuffle(statuses)

    Base.metadata.create_all(bind=engine)
    with SessionLocal.begin() as db:
        categories = {category.slug: category for category in db.scalars(select(Category)).all()}
        users = db.scalars(select(User).where(User.status == "active")).all()
        tags = db.scalars(select(Tag)).all()

        missing = [slug for slug in CATEGORY_CONTENT if slug not in categories]
        if missing:
            raise SystemExit(
                "Thiếu chuyên mục trong database: " + ", ".join(missing)
                + "\nHãy chạy `python -m app.seed` trước."
            )
        if not users:
            raise SystemExit("Chưa có người dùng nào. Hãy chạy `python -m app.seed` trước.")

        # Dọn bài do phiên bản seed cũ sinh ra (slug có kèm tiêu đề) để không nhân đôi dữ liệu
        expected_slugs = {f"bai-ngau-nhien-{index:03d}" for index in range(1, TOTAL + 1)}
        for stale in db.scalars(select(Article).where(Article.slug.like("bai-ngau-nhien-%"))).all():
            if stale.slug not in expected_slugs:
                db.delete(stale)
        db.flush()

        category_slugs = list(CATEGORY_CONTENT)
        for index in range(1, TOTAL + 1):
            data = build_article(rng, rng.choice(category_slugs), index)
            status = statuses[index - 1]

            article = db.scalar(select(Article).where(Article.slug == data["slug"]))
            if article is None:
                article = Article(slug=data["slug"])
                db.add(article)

            article.title = data["title"]
            article.summary = data["summary"]
            article.content = data["content"]
            article.thumbnail_url = data["thumbnail"]
            article.author = rng.choice(users)
            article.category = categories[data["category"]]
            article.status = status
            article.rejection_reason = (
                "Bài viết cần bổ sung nguồn kiểm chứng trước khi gửi duyệt lại."
                if status == "rejected" else None
            )
            article.views_count = data["views"] if status == "published" else rng.randint(0, 40)
            article.is_featured = status == "published" and rng.random() < 0.08
            article.created_at = data["created_at"]
            article.updated_at = data["created_at"]
            db.flush()

            if tags:
                for link in list(article.tag_links):
                    article.tag_links.remove(link)
                db.flush()
                for tag in rng.sample(tags, k=min(len(tags), rng.randint(1, 3))):
                    article.tag_links.append(ArticleTag(tag=tag))

        total = db.scalar(select(func.count()).select_from(Article)) or 0

    print(f"Đã tạo/cập nhật {TOTAL} bài ngẫu nhiên.")
    print(f"Tổng số bài viết trong database: {total}.")
    print("Chạy lại script vẫn an toàn: các bài ngẫu nhiên được cập nhật theo đúng slug.")


if __name__ == "__main__":
    main()
