"""Insert repeatable sample records for the news schema.

Chạy trong thư mục backend/:

    python -m app.seed

- Có thể chạy lại nhiều lần: dữ liệu mẫu được cập nhật theo đúng nội dung trong file này.
- Mật khẩu các tài khoản mẫu lấy từ SEED_USER_PASSWORD trong .env (>= 12 ký tự).
- Slug/tag/slug chuyên mục trùng với dữ liệu mẫu của frontend (js/news-data.js) để
  các đường dẫn có sẵn (?slug=..., ?category_slug=...) vẫn mở đúng bài.
"""

import sys
from datetime import datetime

from sqlalchemy import select

from app import models  # noqa: F401 - register every model before create_all
from app.core.config import settings
from app.core.security import hash_password
from app.crud.article import get_or_create_tags
from app.db.session import Base, SessionLocal, engine
from app.models import Article, ArticleImage, ArticleTag, Category, Comment, Tag, User

# (họ tên, email, vai trò)
USERS = (
    ("Ban biên tập", "editor@example.com", "member"),
    ("Minh Anh", "minhanh@example.com", "member"),
    ("Hải Đăng", "haidang@example.com", "member"),
    ("Thu Hà", "thuha@example.com", "member"),
    ("Quốc Bảo", "quocbao@example.com", "member"),
    ("Độc giả mẫu", "reader@example.com", "member"),
)

# (tên, slug, mô tả)
CATEGORIES = (
    ("Thời sự", "thoi-su", "Tin tức thời sự trong nước và quốc tế."),
    ("Công nghệ", "cong-nghe", "Sản phẩm và xu hướng công nghệ."),
    ("Kinh doanh", "kinh-doanh", "Thị trường, doanh nghiệp và tiêu dùng."),
    ("Đời sống", "doi-song", "Nhịp sống và câu chuyện thường ngày."),
    ("Thế giới", "the-gioi", "Chuyển động nổi bật khắp năm châu."),
)

# (tên, slug)
TAGS = (
    ("AI", "ai"),
    ("Chuyển đổi số", "chuyen-doi-so"),
    ("Tin mới", "tin-moi"),
    ("Thời tiết", "thoi-tiet"),
    ("Đô thị", "do-thi"),
    ("Sức khỏe", "suc-khoe"),
    ("Giao thông", "giao-thong"),
    ("Thương mại điện tử", "thuong-mai-dien-tu"),
    ("Giáo dục", "giao-duc"),
    ("Môi trường", "moi-truong"),
)

ARTICLES = (
    {
        "slug": "dia-phuong-ung-pho-mua-lon",
        "title": "Các địa phương chủ động ứng phó trước đợt mưa lớn diện rộng",
        "summary": "Cơ quan chức năng khuyến cáo người dân theo dõi thông tin thời tiết và chuẩn bị phương án an toàn tại khu vực có nguy cơ ngập.",
        "category": "thoi-su",
        "author": "editor@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=1400&q=85",
        "tags": ["tin-moi", "thoi-tiet", "moi-truong"],
        "views": 1840,
        "featured": True,
        "status": "published",
        "created_at": datetime(2026, 11, 19, 8, 30),
        "images": (
            (
                "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=1200&q=80",
                "Mưa lớn kéo dài tại nhiều khu vực.",
            ),
        ),
        "content": """
          <p>Các đơn vị địa phương đang rà soát khu vực có nguy cơ ngập úng, sạt lở và chuẩn bị lực lượng hỗ trợ khi cần thiết. Nhiều nơi đã kiểm tra hệ thống thoát nước, khơi thông cống rãnh và bố trí điểm sơ tán tạm thời.</p>
          <h2>Ưu tiên an toàn cho người dân</h2>
          <p>Người dân nên cập nhật thông báo từ cơ quan chức năng, hạn chế di chuyển qua vùng nước chảy xiết và chủ động bảo vệ tài sản. Các hộ gia đình ở vùng trũng được khuyến nghị chuẩn bị sẵn đèn pin, nước uống và thuốc men cơ bản.</p>
          <blockquote>“Chủ động từ sớm luôn tốt hơn khắc phục hậu quả” – đại diện ban chỉ huy phòng chống thiên tai chia sẻ.</blockquote>
          <h2>Những việc nên làm</h2>
          <ul>
            <li>Theo dõi bản tin dự báo thời tiết hằng ngày.</li>
            <li>Kê cao đồ dùng điện tử, giấy tờ quan trọng.</li>
            <li>Lưu số điện thoại khẩn cấp của địa phương.</li>
            <li>Kiểm tra và gia cố mái nhà, cửa sổ trước khi mưa lớn.</li>
          </ul>
          <p>Dự báo đợt mưa có thể kéo dài vài ngày, vì vậy các địa phương tiếp tục duy trì chế độ trực ban 24/7 để kịp thời xử lý tình huống phát sinh.</p>
        """,
    },
    {
        "slug": "ai-thay-doi-cach-hoc-tap",
        "title": "Trí tuệ nhân tạo đang thay đổi cách chúng ta học tập",
        "summary": "Công cụ số mở ra thêm lựa chọn cá nhân hóa việc học, đồng thời đặt ra yêu cầu mới về kỹ năng kiểm chứng thông tin.",
        "category": "cong-nghe",
        "author": "minhanh@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1000&q=85",
        "tags": ["ai", "chuyen-doi-so", "giao-duc"],
        "views": 3260,
        "featured": True,
        "status": "published",
        "created_at": datetime(2026, 11, 19, 7, 15),
        "images": (
            (
                "https://images.unsplash.com/photo-1488590528505-98d2b5aba04b?auto=format&fit=crop&w=1200&q=80",
                "Học tập với sự hỗ trợ của công cụ số.",
            ),
        ),
        "content": """
          <p>Các nền tảng học tập ứng dụng trí tuệ nhân tạo có thể gợi ý lộ trình và giải thích kiến thức theo nhu cầu của từng người. Thay vì học theo một giáo trình cố định, người học có thể đặt câu hỏi và nhận phản hồi gần như tức thì.</p>
          <h2>Cá nhân hóa lộ trình</h2>
          <p>Hệ thống ghi nhận điểm mạnh, điểm yếu để đề xuất bài tập phù hợp. Giáo viên cũng có thêm dữ liệu để theo dõi tiến độ của lớp và điều chỉnh cách giảng dạy.</p>
          <h2>Kỹ năng kiểm chứng thông tin</h2>
          <p>Chuyên gia khuyến nghị người học xem đây là công cụ hỗ trợ, kết hợp với nguồn tài liệu đáng tin cậy và tư duy phản biện. Việc đối chiếu nhiều nguồn vẫn là kỹ năng không thể thay thế.</p>
          <p>Một số trường đã đưa hướng dẫn sử dụng công cụ AI vào nội quy học tập, yêu cầu học sinh ghi rõ phần nào có sự trợ giúp của máy và tự trình bày lại nội dung bằng lời của mình.</p>
        """,
    },
    {
        "slug": "doanh-nghiep-nho-ban-hang-da-kenh",
        "title": "Doanh nghiệp nhỏ đẩy mạnh bán hàng đa kênh dịp cuối năm",
        "summary": "Nhiều cửa hàng kết hợp nền tảng trực tuyến và điểm bán truyền thống để tiếp cận khách hàng linh hoạt hơn.",
        "category": "kinh-doanh",
        "author": "haidang@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1000&q=85",
        "tags": ["thuong-mai-dien-tu", "chuyen-doi-so"],
        "views": 1215,
        "featured": True,
        "status": "published",
        "created_at": datetime(2026, 11, 18, 16, 0),
        "content": """
          <p>Việc đồng bộ hàng hóa, chăm sóc khách hàng và giao nhận đang trở thành ưu tiên của nhiều hộ kinh doanh khi mùa mua sắm cuối năm bắt đầu.</p>
          <h2>Bắt đầu từ quy mô phù hợp</h2>
          <p>Các chuyên gia khuyên doanh nghiệp chọn một vài kênh chủ lực thay vì mở mặt bằng ở mọi nền tảng. Dữ liệu bán hàng cần được theo dõi theo tuần để biết kênh nào thực sự hiệu quả.</p>
          <h2>Chú trọng dữ liệu khách hàng</h2>
          <p>Thông tin liên hệ, lịch sử mua và phản hồi của khách cần được lưu trữ cẩn thận, tuân thủ quy định bảo vệ dữ liệu cá nhân. Đây là nền tảng để chăm sóc khách hàng lặp lại thay vì chỉ bán một lần.</p>
          <ul>
            <li>Đồng bộ tồn kho giữa cửa hàng và kênh trực tuyến.</li>
            <li>Trả lời tin nhắn trong vòng vài giờ.</li>
            <li>Đo lường chi phí quảng cáo trên từng đơn hàng.</li>
          </ul>
        """,
    },
    {
        "slug": "khong-gian-xanh-trong-do-thi",
        "title": "Không gian xanh trong đô thị: thay đổi nhỏ, lợi ích dài lâu",
        "summary": "Những khu vườn cộng đồng và tuyến phố nhiều cây xanh đang giúp cư dân có thêm nơi gặp gỡ, thư giãn.",
        "category": "doi-song",
        "author": "thuha@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1441974231531-c6227db76b6e?auto=format&fit=crop&w=1000&q=85",
        "tags": ["do-thi", "moi-truong", "tin-moi"],
        "views": 980,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 18, 9, 20),
        "content": """
          <p>Từ ban công xanh đến các khu vườn nhỏ trong khu dân cư, những sáng kiến gần gũi đang khuyến khích cộng đồng cùng chăm sóc môi trường sống.</p>
          <h2>Chọn cây phù hợp</h2>
          <p>Việc lựa chọn cây theo ánh sáng và diện tích giúp không gian xanh duy trì được lâu. Các nhóm cư dân thường chia nhau tưới cây theo lịch để tránh bỏ sót.</p>
          <h2>Không gian chung cần quy ước</h2>
          <p>Một bảng nội quy ngắn gọn về giờ tưới, phân loại rác và giữ trật tự giúp các mô hình vườn cộng đồng hoạt động bền vững, tránh tranh cãi không cần thiết.</p>
        """,
    },
    {
        "slug": "thanh-pho-giao-thong-ben-vuong",
        "title": "Các thành phố tìm lời giải cho giao thông bền vững",
        "summary": "Giao thông công cộng thuận tiện và hạ tầng thân thiện với người đi bộ là trọng tâm trong nhiều kế hoạch đô thị.",
        "category": "the-gioi",
        "author": "quocbao@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1519501025264-65ba15a82390?auto=format&fit=crop&w=1000&q=85",
        "tags": ["giao-thong", "do-thi"],
        "views": 1530,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 17, 14, 45),
        "content": """
          <p>Nhiều thành phố đang kết hợp cải thiện mạng lưới giao thông công cộng với các tuyến đường an toàn cho người đi bộ và xe đạp.</p>
          <h2>Ưu tiên trải nghiệm hằng ngày</h2>
          <p>Khoảng cách đi bộ tới trạm, tần suất chuyến và khả năng chuyển tuyến là những yếu tố quyết định việc người dân có bỏ xe cá nhân hay không.</p>
          <h2>Cần sự tham gia của cộng đồng</h2>
          <p>Các giải pháp được đánh giá cần phù hợp với đặc điểm dân cư. Việc lắng nghe người sử dụng đường giúp hạn chế những công trình ít phát huy hiệu quả.</p>
        """,
    },
    {
        "slug": "giu-nhip-song-can-bang",
        "title": "Giữ nhịp sống cân bằng giữa guồng quay công việc",
        "summary": "Các chuyên gia sức khỏe gợi ý duy trì thói quen nghỉ ngắn, vận động đều đặn và kết nối với người thân.",
        "category": "doi-song",
        "author": "thuha@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1000&q=85",
        "tags": ["suc-khoe"],
        "views": 2105,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 17, 8, 10),
        "content": """
          <p>Một lịch sinh hoạt ổn định, thời gian nghỉ hợp lý và hoạt động thể chất phù hợp có thể góp phần cải thiện sức khỏe tinh thần.</p>
          <h2>Nghỉ ngắn, đều đặn</h2>
          <p>Những khoảng nghỉ vài phút sau mỗi giờ làm việc giúp giảm căng thẳng mắt và cải thiện khả năng tập trung. Đi bộ ngắn cũng là cách vận động dễ duy trì.</p>
          <h2>Tìm hỗ trợ khi cần</h2>
          <p>Nếu cảm thấy căng thẳng kéo dài, mỗi người nên tìm sự hỗ trợ từ chuyên gia hoặc người đáng tin cậy. Chia sẻ sớm thường giúp tình trạng không trở nên nặng hơn.</p>
        """,
    },
    {
        "slug": "do-thi-thong-minh-du-lieu-mo",
        "title": "Đô thị thông minh bắt đầu từ dữ liệu mở",
        "summary": "Khi dữ liệu giao thông, môi trường được công khai, người dân và doanh nghiệp có thể cùng tạo ra ứng dụng hữu ích.",
        "category": "cong-nghe",
        "author": "minhanh@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=1000&q=85",
        "tags": ["chuyen-doi-so", "do-thi", "ai"],
        "views": 860,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 16, 10, 0),
        "content": """
          <p>Dữ liệu mở giúp các nhóm phát triển xây dựng bản đồ tắc đường, cảnh báo chất lượng không khí hay tra cứu dịch vụ công.</p>
          <h2>Chuẩn hóa và cập nhật</h2>
          <p>Để dữ liệu thực sự hữu ích, cơ quan quản lý cần chuẩn hóa định dạng, cập nhật thường xuyên và bảo vệ thông tin cá nhân.</p>
          <h2>Cộng đồng lập trình viên</h2>
          <p>Sự tham gia của cộng đồng là động lực quan trọng cho các sáng kiến này. Nhiều cuộc thi dữ liệu mở đã tạo ra những công cụ được sử dụng rộng rãi.</p>
        """,
    },
    {
        "slug": "doanh-nghiep-ra-quyet-dinh-bang-du-lieu",
        "title": "Doanh nghiệp ra quyết định nhanh hơn nhờ phân tích dữ liệu",
        "summary": "Bảng điều khiển trực quan giúp quản lý theo dõi doanh thu, tồn kho và hành vi khách hàng theo thời gian thực.",
        "category": "kinh-doanh",
        "author": "haidang@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1000&q=85",
        "tags": ["chuyen-doi-so", "thuong-mai-dien-tu"],
        "views": 740,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 16, 8, 40),
        "content": """
          <p>Thay vì tổng hợp báo cáo thủ công cuối tháng, nhiều doanh nghiệp đã chuyển sang theo dõi chỉ số mỗi ngày.</p>
          <h2>Chọn đúng chỉ số</h2>
          <p>Điều quan trọng là xác định chỉ số gắn với mục tiêu kinh doanh và đảm bảo dữ liệu đầu vào chính xác. Quá nhiều chỉ số dễ khiến đội ngũ mất tập trung.</p>
          <h2>Dữ liệu cần người đọc</h2>
          <p>Bảng điều khiển chỉ có giá trị khi có người chịu trách nhiệm xem và hành động. Nhiều nhóm đặt lịch họp ngắn hằng tuần để rà soát các thay đổi bất thường.</p>
        """,
    },
    {
        "slug": "hoc-lap-trinh-tu-som",
        "title": "Học sinh làm quen lập trình qua những dự án nhỏ",
        "summary": "Các câu lạc bộ lập trình giúp học sinh rèn tư duy logic, làm việc nhóm và tự tin trình bày ý tưởng.",
        "category": "cong-nghe",
        "author": "thuha@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1000&q=85",
        "tags": ["giao-duc", "chuyen-doi-so"],
        "views": 1120,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 15, 15, 30),
        "content": """
          <p>Từ trò chơi đơn giản đến trang web giới thiệu lớp học, các dự án nhỏ giúp học sinh thấy ngay thành quả của mình.</p>
          <h2>Học qua sản phẩm</h2>
          <p>Giáo viên đóng vai trò định hướng, khuyến khích học sinh tự tìm hiểu và chia sẻ kinh nghiệm với nhau. Sản phẩm hoàn chỉnh tạo động lực lớn hơn bài tập rời rạc.</p>
          <h2>Kỹ năng mềm đi kèm</h2>
          <p>Làm việc nhóm, đặt câu hỏi và trình bày ý tưởng là những kỹ năng được rèn luyện song song với kiến thức lập trình.</p>
        """,
    },
    {
        "slug": "quan-an-gia-dinh-chuyen-doi-so",
        "title": "Quán ăn gia đình chuyển mình với đặt món trực tuyến",
        "summary": "Thực đơn số, thanh toán không tiền mặt và đánh giá trực tuyến giúp các quán nhỏ giữ chân khách quen.",
        "category": "kinh-doanh",
        "author": "thuha@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1000&q=85",
        "tags": ["thuong-mai-dien-tu", "chuyen-doi-so"],
        "views": 655,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 15, 11, 5),
        "content": """
          <p>Nhiều chủ quán cho biết đơn hàng trực tuyến chiếm tỷ trọng ngày càng lớn, đặc biệt vào giờ cao điểm buổi trưa.</p>
          <h2>Giữ chất lượng ổn định</h2>
          <p>Thực đơn số giúp khách chọn món nhanh nhưng cũng đòi hỏi nhà bếp chuẩn bị đều tay. Giữ chất lượng món ăn và phản hồi đánh giá kịp thời là yếu tố then chốt.</p>
          <h2>Không bỏ quên khách quen</h2>
          <p>Các quán duy trì kênh liên lạc trực tiếp với khách thường xuyên để thông báo món mới và ưu đãi, tránh phụ thuộc hoàn toàn vào nền tảng trung gian.</p>
        """,
    },
    {
        "slug": "bao-in-va-bao-dien-tu",
        "title": "Báo in và báo điện tử: song hành trong kỷ nguyên số",
        "summary": "Các tòa soạn đang tìm cách kết hợp thế mạnh của cả hai hình thức để phục vụ độc giả tốt hơn.",
        "category": "thoi-su",
        "author": "editor@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1000&q=85",
        "tags": ["chuyen-doi-so", "tin-moi"],
        "views": 1390,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 14, 9, 0),
        "content": """
          <p>Báo in vẫn giữ được nhóm độc giả trung thành, trong khi báo điện tử mang lại tốc độ và khả năng tương tác.</p>
          <h2>Một nội dung, nhiều hình thức</h2>
          <p>Nhiều tòa soạn áp dụng mô hình xuất bản đa nền tảng, một nội dung được biên tập phù hợp cho từng kênh: bài dài cho báo in, bản tin ngắn cho điện thoại.</p>
          <h2>Đầu tư vào chất lượng</h2>
          <p>Dù ở hình thức nào, độ chính xác và sự minh bạch nguồn tin vẫn là yếu tố quyết định niềm tin của độc giả.</p>
        """,
    },
    {
        "slug": "van-hoa-doc-buoi-sang",
        "title": "Văn hóa đọc tin buổi sáng ở các thành phố lớn",
        "summary": "Một tách cà phê và vài trang báo vẫn là thói quen khởi đầu ngày mới của nhiều người trên thế giới.",
        "category": "the-gioi",
        "author": "quocbao@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1495020689067-958852a7765e?auto=format&fit=crop&w=1000&q=85",
        "tags": ["tin-moi"],
        "views": 590,
        "featured": False,
        "status": "published",
        "created_at": datetime(2026, 11, 14, 6, 50),
        "content": """
          <p>Dù đọc trên giấy hay trên điện thoại, nhu cầu cập nhật tin tức đầu ngày vẫn rất phổ biến.</p>
          <h2>Bản tin ngắn lên ngôi</h2>
          <p>Các bản tin tóm tắt ngắn gọn, dễ đọc đang được nhiều độc giả trẻ ưa chuộng. Định dạng này phù hợp với quãng thời gian di chuyển buổi sáng.</p>
          <h2>Thói quen tạo cộng đồng</h2>
          <p>Những quán cà phê mở báo giấy miễn phí vẫn thu hút khách quen, cho thấy việc đọc tin còn là một hoạt động gắn kết xã hội.</p>
        """,
    },
    {
        "slug": "bai-cho-duyet-mua-dong-cao-diem",
        "title": "Mùa đông cao điểm: các bệnh viện chuẩn bị thêm giường bệnh",
        "summary": "Bài viết đang chờ biên tập duyệt trước khi xuất bản trên trang tin.",
        "category": "doi-song",
        "author": "thuha@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=1000&q=85",
        "tags": ["suc-khoe", "tin-moi"],
        "views": 0,
        "featured": False,
        "status": "pending",
        "created_at": datetime(2026, 11, 28, 15, 10),
        "content": """
          <p>Các bệnh viện trên địa bàn cho biết đã tăng cường nhân lực và giường bệnh dự phòng cho mùa cao điểm.</p>
          <p>Bài viết này là dữ liệu mẫu ở trạng thái <strong>pending</strong> để thử chức năng duyệt bài của trang quản trị.</p>
        """,
    },
    {
        "slug": "bai-bi-tu-choi-mau",
        "title": "Bài viết mẫu bị từ chối duyệt",
        "summary": "Dữ liệu mẫu cho trạng thái rejected, kèm lý do từ chối để kiểm tra trang quản trị.",
        "category": "thoi-su",
        "author": "minhanh@example.com",
        "thumbnail": "https://images.unsplash.com/photo-1504711434969-e33886168f5c?auto=format&fit=crop&w=1000&q=85",
        "tags": ["tin-moi"],
        "views": 0,
        "featured": False,
        "status": "rejected",
        "created_at": datetime(2026, 11, 27, 10, 0),
        "rejection_reason": "Thiếu nguồn kiểm chứng cho số liệu trong bài; cần bổ sung trích dẫn trước khi gửi duyệt lại.",
        "content": """
          <p>Bài viết mẫu ở trạng thái <strong>rejected</strong>.</p>
          <p>Dùng để thử chức năng từ chối kèm lý do, gửi duyệt lại và hiển thị lý do cho tác giả.</p>
        """,
    },
)

# Bài mẫu của phiên bản seed cũ không còn dùng -> xoá khi chạy seed (chỉ khi đúng slug + tiêu đề).
LEGACY_SAMPLE_ARTICLES = {
    "ai-thay-doi-cach-lam-viec": "Trí tuệ nhân tạo đang thay đổi cách làm việc",
    "do-thi-xanh-thay-doi-nho": "Đô thị xanh bắt đầu từ những thay đổi nhỏ",
}

# (slug bài, email người bình luận, nội dung, thời điểm)
COMMENTS = (
    (
        "dia-phuong-ung-pho-mua-lon",
        "reader@example.com",
        "Cảm ơn bài viết, thông tin rất hữu ích.",
        datetime(2026, 11, 19, 10, 5),
    ),
    (
        "dia-phuong-ung-pho-mua-lon",
        "minhanh@example.com",
        "Mong tòa soạn cập nhật thêm tình hình các tuyến đường bị ngập.",
        datetime(2026, 11, 19, 11, 30),
    ),
    (
        "ai-thay-doi-cach-hoc-tap",
        "reader@example.com",
        "Phần kỹ năng kiểm chứng thông tin rất cần thiết với học sinh hiện nay.",
        datetime(2026, 11, 19, 9, 45),
    ),
)


def _clean(content: str) -> str:
    """Bỏ khoảng trắng thừa ở đầu/cuối mỗi dòng của khối HTML nhiều dòng."""
    return "\n".join(line.strip() for line in content.strip().splitlines())


def main() -> None:
    # Console Windows mặc định dùng cp1252 -> in tiếng Việt sẽ lỗi UnicodeEncodeError
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    if len(settings.SEED_USER_PASSWORD) < 12:
        raise SystemExit(
            "SEED_USER_PASSWORD trong .env phải có ít nhất 12 ký tự trước khi chạy seed."
        )

    Base.metadata.create_all(bind=engine)
    with SessionLocal.begin() as db:
        users_by_email: dict[str, User] = {}
        for full_name, email, role in USERS:
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                user = User(
                    full_name=full_name,
                    email=email,
                    password_hash=hash_password(settings.SEED_USER_PASSWORD),
                    role=role,
                    status="active",
                )
                db.add(user)
                db.flush()
            else:
                # Giữ mật khẩu hiện có, chỉ đồng bộ tên/vai trò theo dữ liệu mẫu
                user.full_name = full_name
                user.role = role
            users_by_email[email] = user

        categories_by_slug: dict[str, Category] = {}
        for name, slug, description in CATEGORIES:
            category = db.scalar(select(Category).where(Category.slug == slug))
            if category is None:
                category = Category(name=name, slug=slug, description=description)
                db.add(category)
                db.flush()
            categories_by_slug[slug] = category

        tags_by_slug: dict[str, Tag] = {}
        for name, slug in TAGS:
            tag = db.scalar(select(Tag).where(Tag.slug == slug))
            if tag is None:
                tag = Tag(name=name, slug=slug)
                db.add(tag)
                db.flush()
            tags_by_slug[slug] = tag

        articles_by_slug: dict[str, Article] = {}
        for data in ARTICLES:
            article = db.scalar(select(Article).where(Article.slug == data["slug"]))
            if article is None:
                article = Article(slug=data["slug"])
                db.add(article)

            article.title = data["title"]
            article.summary = data["summary"]
            article.content = _clean(data["content"])
            article.thumbnail_url = data["thumbnail"]
            article.author = users_by_email[data["author"]]
            article.category = categories_by_slug[data["category"]]
            article.status = data["status"]
            article.rejection_reason = data.get("rejection_reason")
            article.views_count = data["views"]
            article.is_featured = data["featured"]
            article.created_at = data["created_at"]
            article.updated_at = data["created_at"]
            db.flush()
            articles_by_slug[data["slug"]] = article

            # Gắn lại tag theo đúng danh sách mẫu (chạy lại vẫn không nhân đôi)
            for link in list(article.tag_links):
                article.tag_links.remove(link)
            db.flush()
            for tag in get_or_create_tags(db, [tags_by_slug[slug].name for slug in data["tags"]]):
                article.tag_links.append(ArticleTag(tag=tag))

            # Ảnh minh họa trong bài (bỏ ảnh cũ không còn trong mẫu)
            wanted_images = {url for url, _ in data.get("images", ())}
            for image in list(article.images):
                if image.image_url not in wanted_images:
                    article.images.remove(image)
            existing_images = {image.image_url for image in article.images}
            for url, caption in data.get("images", ()):
                if url not in existing_images:
                    article.images.append(ArticleImage(image_url=url, caption=caption))

        # Dọn hai bài mẫu của seed cũ để trang tin chỉ còn bộ dữ liệu mới
        for slug, title in LEGACY_SAMPLE_ARTICLES.items():
            legacy = db.scalar(
                select(Article).where(Article.slug == slug, Article.title == title)
            )
            if legacy is not None:
                db.delete(legacy)
        db.flush()

        for article_slug, email, content, created_at in COMMENTS:
            article = articles_by_slug[article_slug]
            author = users_by_email[email]
            exists = db.scalar(
                select(Comment.id).where(
                    Comment.article_id == article.id,
                    Comment.user_id == author.id,
                    Comment.content == content,
                )
            )
            if exists is None:
                db.add(
                    Comment(
                        article_id=article.id,
                        user_id=author.id,
                        content=content,
                        created_at=created_at,
                    )
                )

    print(
        f"Đã khởi tạo dữ liệu mẫu: {len(ARTICLES)} bài viết, "
        f"{len(CATEGORIES)} chuyên mục, {len(TAGS)} tag, {len(USERS)} người dùng."
    )
    print("Seed có thể chạy lại an toàn; các bài mẫu sẽ được cập nhật theo file này.")


if __name__ == "__main__":
    main()
